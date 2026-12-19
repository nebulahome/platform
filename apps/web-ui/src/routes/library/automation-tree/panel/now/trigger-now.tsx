/**
 * A trigger's Now card (Appendix A.1, Appendix C §10.1): what the entity reads now, when the time,
 * the sun or the quietest time next comes, the calendar's next event (asked of the engine), the last
 * event or the last call - and what that means for the block.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  automationTriggerSchema,
  clockAtToCron,
  compareNumbers,
  numericReadingOf,
  QUIET_TIME_ENTITY_ID,
  stateTokenOf,
  TWICE_DAILY_SUN_EVENTS,
  type AutomationTestReply,
  type AutomationTrigger,
  type ComparisonOperator,
} from '@nebulahome/contracts';
import { AppIcon, NowCard, ReadingBar } from '@nebulahome/ui';

import { dateTimeFormat } from '@/i18n/formatters';
import { defineMessage, text, translate } from '@/i18n/messages';
import { daysPhrase } from '@/lib/block-summary';
import { humanise } from '@/lib/command-choices';
import { cronWords, nextCronRuns, shortMoment } from '@/lib/cron-words';
import { formatDuration } from '@/lib/duration';
import { clockText, runDayTime } from '@/lib/format-time';
import { cancelAutomationTest, fetchWebhooks, testAutomationBlock } from '@/library/api';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { readingOf } from '@/routes/library/automation/entity-match-fields';
import { stateLabel } from '@/routes/library/automation/state-choices';
import { clockWords, SunArc } from '@/routes/library/automation-tree/panel/fields/sun-arc';
import {
  POLAR_MOMENTS,
  SUN_MOMENTS,
} from '@/routes/library/automation-tree/panel/fields/sun-words';
import { clockOf } from '@/routes/library/automation-tree/panel/now/condition-now';
import { readingBarOf } from '@/routes/library/automation-tree/panel/now/reading-scale';
import {
  sunDayOf,
  sunHourToday,
  useHouseNow,
} from '@/routes/library/automation-tree/panel/now/use-house-now';
import { resolveTargetView } from '@/routes/library/targets/group-entity';
import { domainNoun } from '@/routes/library/targets/target-words';

/** How long after a change the calendar's next event is asked again. */
const ASK_AFTER_MS = 400;

/** What an entity does when it enters a state, in the card's words. */
const VERBS: Readonly<Record<string, ReturnType<typeof defineMessage>>> = {
  open: defineMessage('automationPanels.now.verbs.open', 'opens'),
  closed: defineMessage('automationPanels.now.verbs.closed', 'closes'),
  on: defineMessage('automationPanels.now.verbs.on', 'turns on'),
  off: defineMessage('automationPanels.now.verbs.off', 'turns off'),
  locked: defineMessage('automationPanels.now.verbs.locked', 'locks'),
  unlocked: defineMessage('automationPanels.now.verbs.unlocked', 'unlocks'),
  playing: defineMessage('automationPanels.now.verbs.playing', 'starts playing'),
  docked: defineMessage('automationPanels.now.verbs.docked', 'docks'),
};

/** How a number crosses its line, in the card's words. */
const CROSSINGS: Readonly<Record<ComparisonOperator, ReturnType<typeof defineMessage>>> = {
  lt: defineMessage('automationPanels.now.cross.lt', 'drops below'),
  lte: defineMessage('automationPanels.now.cross.lte', 'drops to'),
  gt: defineMessage('automationPanels.now.cross.gt', 'rises above'),
  gte: defineMessage('automationPanels.now.cross.gte', 'reaches'),
  eq: defineMessage('automationPanels.now.cross.eq', 'becomes'),
  neq: defineMessage('automationPanels.now.cross.neq', 'stops being'),
};

/**
 * When a moment comes, from now: "Today at 07:30", "Tomorrow at 07:30", "Thursday at 07:30", or
 * further away its short date.
 *
 * @param at - The moment.
 * @param now - Now.
 * @param timeZone - The house's zone.
 * @returns The words.
 */
export function dayAtWords(at: Date, now: Date, timeZone: string): string {
  const time = clockWords(clockOf(at, timeZone).minutes / 60);
  const start = now.getTime() - clockOf(now, timeZone).minutes * 60_000;
  const days = Math.floor((at.getTime() - start) / 86_400_000);

  if (days <= 0) {
    return translate('automationPanels.now.todayAt', 'Today at {{time}}', { time });
  }

  if (days === 1) {
    return translate('automationPanels.now.tomorrowAt', 'Tomorrow at {{time}}', { time });
  }

  return days < 7
    ? translate('automationPanels.now.dayAt', '{{day}} at {{time}}', {
        day: dateTimeFormat({ weekday: 'long', timeZone }).format(at),
        time,
      })
    : shortMoment(at, timeZone);
}

/**
 * The first letter made a capital.
 *
 * @param words - The words.
 * @returns Them, capitalised.
 */
function capital(words: string): string {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * What the engine says the trigger next does: asked a moment after each change, the answer before
 * kept meanwhile.
 *
 * @param trigger - The trigger.
 * @param isAsked - Whether to ask at all.
 * @returns The engine's answer, or null while there is none.
 */
function useTriggerAnswer(
  trigger: AutomationTrigger,
  isAsked: boolean,
): AutomationTestReply | null {
  const [answer, setAnswer] = useState<AutomationTestReply | null>(null);
  const fingerprint = JSON.stringify(trigger);

  useEffect(() => {
    const parsed = automationTriggerSchema.safeParse(JSON.parse(fingerprint));

    if (!isAsked || !parsed.success) {
      return undefined;
    }

    const testId = crypto.randomUUID();
    let isCurrent = true;
    const timer = setTimeout(() => {
      testAutomationBlock({ testId, target: { kind: 'trigger', trigger: parsed.data } }).then(
        (reply) => {
          if (isCurrent) {
            setAnswer(reply);
          }
        },
        () => undefined,
      );
    }, ASK_AFTER_MS);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
      void cancelAutomationTest(testId).catch(() => undefined);
    };
  }, [fingerprint, isAsked]);

  return answer;
}

/**
 * Renders a trigger's Now card.
 *
 * @param props - The trigger.
 * @param props.trigger - The trigger.
 * @returns The card, or nothing.
 */
export function TriggerNow(props: { readonly trigger: AutomationTrigger }) {
  const { trigger } = props;
  const { t } = useTranslation();
  const house = useEditorHouse();
  const now = useHouseNow();
  const answer = useTriggerAnswer(trigger, trigger.type === 'calendar');
  const webhooks = useQuery({
    queryKey: ['library', 'webhooks'],
    enabled: trigger.type === 'webhook',

    /**
     * Reads the webhooks, for this one's last call.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns The webhooks.
     */
    queryFn: async ({ signal }: { signal: AbortSignal }) => fetchWebhooks(signal),
  });

  switch (trigger.type) {
    case 'entity': {
      const hold =
        trigger.forMs === null || trigger.forMs === undefined
          ? null
          : formatDuration(trigger.forMs);

      if (trigger.target.kind !== 'entity') {
        const resolved = resolveTargetView(trigger.target, house.membersOf);
        const total = resolved.activeMembers.length;
        const nouns =
          resolved.domain === undefined
            ? t('targets.picker.tab.entities', 'Entities').toLocaleLowerCase()
            : domainNoun(resolved.domain, total);

        if (trigger.change.kind === 'numeric') {
          const { operator, value } = trigger.change;
          const count = resolved.activeMembers.filter((member) => {
            const reading = numericReadingOf(house.stateOf(member.entityId));

            return reading !== undefined && compareNumbers(operator, reading, value);
          }).length;
          const unit = readingOf(resolved.entity)?.unit ?? '';

          return (
            <NowCard
              tone="lane"
              icon={<AppIcon id="gauge" size={19} />}
              label={t('automationPanels.now.rightNow', 'Right now')}
              value={t(
                'automationPanels.now.groupPast',
                '{{count}} of {{total}} {{nouns}} are past the line',
                { count, total, nouns },
              )}
              note={t(
                'automationPanels.now.crossNote',
                'It wakes when it {{cross}} {{value}}{{hold}}.',
                {
                  cross: text(CROSSINGS[operator]),
                  value: `${String(value)} ${unit}`.trim(),
                  hold:
                    hold === null
                      ? ''
                      : t('automationPanels.now.staysThere', ' and stays there {{hold}}', { hold }),
                },
              )}
            />
          );
        }

        const { from, to } = trigger.change;
        const count =
          to === null || to === undefined
            ? 0
            : resolved.activeMembers.filter(
                (member) => stateTokenOf(house.stateOf(member.entityId)) === to,
              ).length;

        return (
          <NowCard
            tone="lane"
            icon={<AppIcon id="activity" size={19} />}
            label={t('automationPanels.now.rightNow', 'Right now')}
            value={
              to === null || to === undefined
                ? t('automationPanels.now.groupWatched', '{{total}} {{nouns}} watched', {
                    total,
                    nouns,
                  })
                : t(
                    'automationPanels.now.groupState',
                    '{{count}} of {{total}} {{nouns}} are {{state}}',
                    {
                      count,
                      total,
                      nouns,
                      state: stateLabel(to, resolved.entity),
                    },
                  )
            }
            note={
              to === null || to === undefined
                ? t('automationPanels.now.anyChange', 'Any change wakes it.')
                : t(
                    'automationPanels.now.wakesWhen',
                    'It wakes when it {{verb}}{{from}}{{hold}}.',
                    {
                      verb:
                        VERBS[to] === undefined
                          ? t('automationPanels.now.becomes', 'becomes {{state}}', {
                              state: stateLabel(to, resolved.entity),
                            })
                          : text(VERBS[to]),
                      from:
                        from === null || from === undefined
                          ? ''
                          : t('automationPanels.now.fromState', ' from {{state}}', {
                              state: stateLabel(from, resolved.entity),
                            }),
                      hold:
                        hold === null
                          ? ''
                          : t('automationPanels.now.afterHold', ', after {{hold}}', { hold }),
                    },
                  )
            }
          />
        );
      }

      const entityId = trigger.target.entityId;
      const entity = house.entityOf(entityId);
      const name = house.names.entity(entityId) ?? entityId;
      const state = house.stateOf(entityId);

      if (trigger.change.kind === 'numeric') {
        const { operator, value } = trigger.change;
        const unit = readingOf(entity)?.unit ?? '';
        const reading = numericReadingOf(state);

        return (
          <NowCard
            tone="lane"
            icon={<AppIcon id="gauge" size={19} />}
            label={t('automationPanels.now.rightNow', 'Right now')}
            value={reading === undefined ? '—' : `${String(reading)} ${unit}`.trim()}
            note={t(
              'automationPanels.now.crossNote',
              'It wakes when it {{cross}} {{value}}{{hold}}.',
              {
                cross: text(CROSSINGS[operator]),
                value: `${String(value)} ${unit}`.trim(),
                hold:
                  hold === null
                    ? ''
                    : t('automationPanels.now.staysThere', ' and stays there {{hold}}', { hold }),
              },
            )}
          >
            <ReadingBar {...readingBarOf(entity, operator, value, reading ?? null)} />
          </NowCard>
        );
      }

      const { from, to } = trigger.change;
      const token = stateTokenOf(state);

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="activity" size={19} />}
          label={t('automationPanels.now.rightNow', 'Right now')}
          value={t('automationPanels.now.entityIs', '{{entity}} is {{state}}', {
            entity: name,
            state: token === undefined ? '—' : stateLabel(token, entity),
          })}
          note={
            to === null || to === undefined
              ? t('automationPanels.now.anyChange', 'Any change wakes it.')
              : t('automationPanels.now.wakesWhen', 'It wakes when it {{verb}}{{from}}{{hold}}.', {
                  verb:
                    VERBS[to] === undefined
                      ? t('automationPanels.now.becomes', 'becomes {{state}}', {
                          state: stateLabel(to, entity),
                        })
                      : text(VERBS[to]),
                  from:
                    from === null || from === undefined
                      ? ''
                      : t('automationPanels.now.fromState', ' from {{state}}', {
                          state: stateLabel(from, entity),
                        }),
                  hold:
                    hold === null
                      ? ''
                      : t('automationPanels.now.afterHold', ', after {{hold}}', { hold }),
                })
          }
        />
      );
    }
    case 'time': {
      const { at } = trigger;

      if (at.kind === 'cron') {
        const words = cronWords(at.expression);
        const next = words === null ? null : nextCronRuns(at.expression, now.timeZone, 3, now.now);

        if (words === null || next === null || next.length === 0) {
          return (
            <NowCard
              tone="danger"
              icon={<AppIcon id="triangle-alert" size={19} />}
              label={t('automationPanels.now.cronUnreadable', 'Cron cannot read this')}
              value={t('automationPanels.now.notSchedule', 'Not a schedule')}
              note={t('automationPanels.now.fiveOrSix', 'It needs five or six fields.')}
            />
          );
        }

        const [first, ...rest] = next;

        return (
          <NowCard
            tone="lane"
            icon={<AppIcon id="calendar-clock" size={19} />}
            label={t('automationPanels.now.next', 'Next')}
            value={first === undefined ? '—' : shortMoment(first, now.timeZone)}
            note={
              rest.length === 0
                ? `${words}.`
                : t('automationPanels.now.cronThen', '{{words}}. Then {{later}}.', {
                    words,
                    later: rest.map((moment) => shortMoment(moment, now.timeZone)).join(', '),
                  })
            }
          />
        );
      }

      if (at.kind === 'entity') {
        const held = house.stateOf(at.entityId)?.time_of_day?.value ?? null;

        return (
          <NowCard
            tone="lane"
            icon={<AppIcon id="clock" size={19} />}
            label={t('automationPanels.now.next', 'Next')}
            value={t('automationPanels.now.todayAt', 'Today at {{time}}', {
              time: held === null ? '—' : held.slice(0, 5),
            })}
            note={t(
              'automationPanels.now.entityTime',
              'The time {{entity}} holds now. It moves when that changes.',
              { entity: house.names.entity(at.entityId) ?? at.entityId },
            )}
          />
        );
      }

      const [next] = nextCronRuns(clockAtToCron(at), now.timeZone, 1, now.now) ?? [];
      const months = at.months ?? [];

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="clock" size={19} />}
          label={t('automationPanels.now.next', 'Next')}
          value={next === undefined ? '—' : dayAtWords(next, now.now, now.timeZone)}
          note={`${capital(daysPhrase(at.weekdays ?? []))}${
            months.length === 0
              ? ''
              : `, ${months.map((month) => humanise(month).slice(0, 3)).join(', ')}`
          }.`}
        />
      );
    }
    case 'sun': {
      const moment = SUN_MOMENTS[trigger.event];

      if (POLAR_MOMENTS.has(trigger.event)) {
        return (
          <NowCard
            tone="neutral"
            icon={<AppIcon id="sun" size={19} />}
            label={t('automationPanels.now.whereHouseIs', 'Where this house is')}
            value={t('automationPanels.now.neverHappens', 'It never happens')}
            note={t(
              'automationPanels.now.polarNote',
              'Midnight sun and polar night happen only near the poles.',
            )}
          />
        );
      }

      if (now.position === null) {
        return (
          <NowCard
            tone="warning"
            icon={<AppIcon id="triangle-alert" size={19} />}
            label={t('automationPanels.now.today', 'Today')}
            value={t('automationPanels.now.noPosition', 'The house has no position')}
            note={t(
              'automationPanels.now.noPositionNote',
              'Set where the house is in Settings, and the sun’s times follow.',
            )}
          />
        );
      }

      const { position } = now;
      const day = sunDayOf(position, now.now, now.timeZone);

      if (trigger.event === 'elevation_changed') {
        return (
          <NowCard
            tone="lane"
            icon={<AppIcon id="activity" size={19} />}
            label={t('automationPanels.now.howOften', 'How often')}
            value={t('automationPanels.now.everyMinute', 'About once a minute')}
            note={t(
              'automationPanels.now.elevationNote',
              'Each time the sun’s elevation is reported.',
            )}
          >
            {day === null ? undefined : <SunArc label={text(moment.label)} isBare {...day} />}
          </NowCard>
        );
      }

      const periods =
        TWICE_DAILY_SUN_EVENTS.has(trigger.event) && trigger.period === undefined
          ? (['morning', 'evening'] as const)
          : ([trigger.period] as const);
      /**
       * When the moment comes today, with or without the offset.
       *
       * @param isOffset - Whether the offset is applied.
       * @returns The hours.
       */
      const hours = (isOffset: boolean): number[] =>
        periods.flatMap((period) => {
          const hour = sunHourToday(
            {
              event: trigger.event,
              ...(period === undefined ? {} : { period }),
              ...(isOffset && trigger.offsetMinutes !== undefined
                ? { offsetMinutes: trigger.offsetMinutes }
                : {}),
              ...(trigger.elevation === undefined ? {} : { elevation: trigger.elevation }),
              ...(trigger.direction === undefined ? {} : { direction: trigger.direction }),
            },
            position,
            now.now,
            now.timeZone,
          );

          return hour === null ? [] : [hour];
        });
      const times = hours(true);

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id={moment.icon} size={19} />}
          label={t('automationPanels.now.today', 'Today')}
          value={
            times.length === 0
              ? t('automationPanels.now.notToday', 'Not today')
              : times.map((hour) => clockWords(hour)).join(t('automationPanels.now.and', ' and '))
          }
          note={
            trigger.offsetMinutes === undefined
              ? text(moment.note)
              : t('automationPanels.now.thenOffset', '{{moment}} at {{times}}, then the offset.', {
                  moment: text(moment.label),
                  times: hours(false)
                    .map((hour) => clockWords(hour))
                    .join(t('automationPanels.now.and', ' and ')),
                })
          }
        >
          {day === null ? undefined : (
            <SunArc
              label={text(moment.label)}
              isBare
              {...day}
              marks={times}
              elevation={trigger.event === 'elevation_crossed' ? (trigger.elevation ?? 10) : null}
            />
          )}
        </NowCard>
      );
    }
    case 'quiet': {
      const held = house.stateOf(QUIET_TIME_ENTITY_ID)?.time_of_day?.value ?? '03:00';
      const [hours = 3, minutes = 0] = held.split(':').map(Number);
      const at = hours + (minutes + (trigger.offsetMinutes ?? 0)) / 60;

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="moon" size={19} />}
          label={t('automationPanels.now.next', 'Next')}
          value={t('automationPanels.now.tomorrowAt', 'Tomorrow at {{time}}', {
            time: clockWords(at),
          })}
          note={t(
            'automationPanels.now.quietNote',
            'The house is usually quietest at {{time}}, as its sensors have learned.',
            { time: held.slice(0, 5) },
          )}
        />
      );
    }
    case 'calendar': {
      const nextAt = answer?.kind === 'trigger' ? answer.nextAt : null;

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="calendar" size={19} />}
          label={t('automationPanels.now.next', 'Next')}
          value={
            answer === null
              ? '…'
              : nextAt === null
                ? t('automationPanels.now.noEvent', 'No event coming')
                : dayAtWords(new Date(nextAt), now.now, now.timeZone)
          }
          {...(answer?.kind === 'trigger' && answer.detail !== '' ? { note: answer.detail } : {})}
        />
      );
    }
    case 'event': {
      const members = trigger.target === undefined ? [] : house.membersOf(trigger.target);
      const events =
        trigger.target === undefined
          ? []
          : trigger.target.kind === 'entity'
            ? [house.stateOf(trigger.target.entityId)?.event]
            : members.map((member) => house.stateOf(member.entityId)?.event);
      const latest = events
        .filter(
          (entry): entry is NonNullable<typeof entry> =>
            entry?.eventType !== null && entry?.eventType !== undefined,
        )
        .toSorted((left, right) => {
          const leftTime = left.at === null ? -Infinity : new Date(left.at).getTime();
          const rightTime = right.at === null ? -Infinity : new Date(right.at).getTime();

          return rightTime - leftTime;
        })[0];

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="circle-dot" size={19} />}
          label={t('automationPanels.now.lastEvent', 'Last event')}
          value={
            trigger.target === undefined
              ? t('automationPanels.event.anyEntity', 'Any event entity')
              : latest?.eventType === null || latest?.eventType === undefined
                ? '—'
                : `${humanise(latest.eventType)}${latest.at === null ? '' : ` · ${clockText(new Date(latest.at))}`}`
          }
          note={t(
            'automationPanels.now.eventNote',
            'Each new event wakes it, the same one twice in a row included.',
          )}
        />
      );
    }
    case 'webhook': {
      const last = webhooks.data?.find((hook) => hook.hookId === trigger.hookId)?.lastCall ?? null;

      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="webhook" size={19} />}
          label={t('automationPanels.now.lastCall', 'Last call')}
          value={
            last === null
              ? t('automationPanels.now.neverCalled', 'Never called')
              : `${capital(runDayTime(new Date(last.time)))} · ${String(last.status)}`
          }
          {...(last === null
            ? {}
            : {
                note: t(
                  'automationPanels.now.callNote',
                  'From {{ip}}. The body of a call is not read.',
                  { ip: last.remoteIp },
                ),
              })}
        />
      );
    }
    case 'manual': {
      return (
        <NowCard
          tone="lane"
          icon={<AppIcon id="mouse-pointer-click" size={19} />}
          label={t('automationPanels.now.byHand', 'Started by hand')}
          value={t('automationPanels.now.onlyAsked', 'Only when asked')}
          note={t(
            'automationPanels.now.manualNote',
            'Run now here or in the list, another automation’s Run automation block, or the API.',
          )}
        />
      );
    }
  }
}
