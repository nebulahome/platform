/**
 * What happened lately (`K-New`, Activity): the newest changes of the house, an area or a few
 * entities, one row each, read only. The tall card writes a dot and a line per change; the large
 * card gives each its chip and a second line. A row opens its entity.
 *
 * Read from the hub's history (`GET /activity`), worded as the device page's activity is
 * (`device-activity.ts`), and read again a moment after the live channel says what it follows
 * changed.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { membersOf, type DashboardActivityCard } from '@nebulahome/contracts';
import { AppIcon, cn, type UiIconId } from '@nebulahome/ui';

import { kindName } from '@/dashboard/card-options';
import { clockText } from '@/lib/format-time';
import { activityLinesOf, type ActivityLine, type ActivityTone } from '@/library/device-activity';
import { Caption, CardEmpty } from '@/routes/dashboard/cards/card-kit';
import { CardFrame } from '@/routes/dashboard/cards/card-parts';
import { OverviewHead } from '@/routes/dashboard/cards/overview-parts';
import { useActivityEntries } from '@/routes/dashboard/cards/timeline-data';
import type { DashboardData } from '@/routes/dashboard/use-dashboard-data';
import { entityPath } from '@/routes/library/entity/entity-path';

/** What the card needs. */
export type ActivityCardProps = {
  /** The card as the layout stores it. */
  readonly card: DashboardActivityCard;

  /** What the page read for its cards. */
  readonly data: DashboardData;
};

/** How each kind of change is marked: its dot, its chip, its glyph. */
const MARKS: Readonly<
  Record<ActivityTone, { readonly dot: string; readonly chip: string; readonly icon: UiIconId }>
> = {
  on: { dot: 'bg-primary', chip: 'bg-primary/14 text-primary', icon: 'power' },
  off: {
    dot: 'bg-foreground-subtle',
    chip: 'bg-surface-raised text-foreground-subtle',
    icon: 'power',
  },
  change: { dot: 'bg-cyan', chip: 'bg-cyan/14 text-cyan', icon: 'activity' },
  offline: { dot: 'bg-warning', chip: 'bg-warning/14 text-warning', icon: 'wifi-off' },
  online: { dot: 'bg-success', chip: 'bg-success/14 text-success', icon: 'wifi' },
};

/**
 * What a change came to, briefly: what it turned into, or "turned on" for a switch.
 *
 * @param line - The change, as the device page words it.
 * @returns "open", "turned on", "locked".
 */
function happenedOf(line: ActivityLine): string {
  const only = line.changes.length === 1 ? line.changes[0] : undefined;

  return (
    line.tone === 'on' || line.tone === 'off' || only === undefined ? line.summary : only.after
  ).toLowerCase();
}

/**
 * Renders what happened lately.
 *
 * @param props - See {@link ActivityCardProps}.
 * @returns The card.
 */
export function ActivityCard(props: ActivityCardProps) {
  const { t } = useTranslation();

  const { card, data } = props;
  const isLarge = card.h >= 3;
  const limit = isLarge ? 6 : 5;
  const target = card.target;
  const followed = membersOf(target, data.house).flatMap((id) => {
    const entity = data.entityById.get(id);

    return entity === undefined ? [] : [entity];
  });
  const canRead = followed.some((entity) => data.canReadHistory(entity));
  // A few more than shown: a change several entities share becomes one line.
  const entries = useActivityEntries(target, limit * 2, canRead);
  const lines =
    entries === undefined
      ? undefined
      : activityLinesOf(entries, data.entityById, '').slice(0, limit);
  const title = card.title ?? kindName('activity');
  const where =
    target.kind === 'area'
      ? data.areas.find((area) => area.key === target.areaKey)?.kind === 'house'
        ? t('dashboard.cards.activityCard.wholeHouse', 'Whole house')
        : (data.areas.find((area) => area.key === target.areaKey)?.name ??
          followed[0]?.areaName ??
          target.areaKey)
      : target.kind === 'tag'
        ? (data.tags.find((tag) => tag.key === target.tagKey)?.name ?? target.tagKey)
        : target.kind === 'entity'
          ? (data.entityById.get(target.entityId)?.name ?? target.entityId)
          : t('dashboard.cards.activityCard.entities', {
              count: target.entityIds.length,
              defaultValue_one: '{{count}} entity',
              defaultValue_other: '{{count}} entities',
            });

  return (
    <CardFrame label={title}>
      <OverviewHead
        icon="activity"
        chip="bg-primary/14 text-primary"
        title={title}
        subtitle={where}
        tail={<Caption>{t('dashboard.cards.activityCard.today', 'Today')}</Caption>}
      />

      {!canRead ? (
        <CardEmpty>
          {t('dashboard.cards.activityCard.cannotRead', 'You may not read what happened here')}
        </CardEmpty>
      ) : lines === undefined ? (
        <div className="mt-3 flex flex-col gap-2.5" aria-hidden="true">
          {Array.from({ length: limit }, (unused, index) => (
            <span key={index} className="h-4 animate-pulse rounded-chip bg-surface-raised" />
          ))}
        </div>
      ) : lines.length === 0 ? (
        <CardEmpty>{t('dashboard.cards.activityCard.quiet', 'Nothing happened yet')}</CardEmpty>
      ) : (
        <ul className={cn('flex min-h-0 flex-col', isLarge ? 'mt-2.5' : 'mt-3 gap-0.5')}>
          {lines.map((line, index) => {
            const mark = MARKS[line.tone];
            const entityId = line.entries[0]?.entityId;
            const area = entityId === undefined ? null : data.entityById.get(entityId)?.areaName;
            const time = clockText(line.time);

            return (
              <li
                key={line.key}
                className="animate-rise"
                /* eslint-disable-next-line react/forbid-dom-props -- the rows arrive in order. */
                style={{ animationDelay: `${String(index * 30)}ms`, animationFillMode: 'both' }}
              >
                <Link
                  to={entityId === undefined ? '' : entityPath(entityId)}
                  className={cn(
                    'flex min-w-0 items-center gap-2.5 rounded-chip transition-colors duration-150 hover:bg-foreground/3',
                    isLarge ? 'h-10.5 border-t border-border' : 'h-6.5',
                  )}
                >
                  {isLarge ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-field',
                        mark.chip,
                      )}
                    >
                      <AppIcon id={mark.icon} size={14} />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn('size-1.5 shrink-0 rounded-full', mark.dot)}
                    />
                  )}
                  {isLarge ? (
                    <span className="flex min-w-0 grow flex-col">
                      <span className="truncate text-ui-sm">
                        {t('dashboard.cards.activityCard.line', '{{what}} {{happened}}', {
                          what: line.title,
                          happened: happenedOf(line),
                        })}
                      </span>
                      <span className="truncate text-label text-foreground-subtle">
                        {area ?? line.summary}
                      </span>
                    </span>
                  ) : (
                    <span className="min-w-0 grow truncate text-caption">
                      <span className="text-foreground">
                        {t('dashboard.cards.activityCard.line', '{{what}} {{happened}}', {
                          what: line.title,
                          happened: happenedOf(line),
                        })}
                      </span>
                      {area === null || area === undefined ? null : (
                        <span className="text-foreground-subtle"> · {area}</span>
                      )}
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-label text-foreground-subtle tabular-nums">
                    {time}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </CardFrame>
  );
}
