/**
 * Activity (board FW-Page, FW-States): the last five minutes, one row per address, live, whatever the period. The
 * page's filters narrow it the way they narrow the summary. A row stays where it is and counts up; a new address
 * comes in at the top - unless a column is sorted. Eight rows, then the rest on request; a whole row opens its
 * address. Pause holds the list still and counts what waits.
 *
 * The topic is followed only while the page is open (HANDOFF_FIREWALL.md §9.4): on subscribing, the server sends
 * the whole list, then the changes at most once a second.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallLiveRow } from '@nebulahome/contracts';
import { AppIcon, Button, cn, Loading, SortHeader, type SortState } from '@nebulahome/ui';

import { isContainer, serviceName, shortAddress } from '@/firewall/firewall-text';
import {
  barsAt,
  EMPTY_ACTIVITY,
  setPaused,
  takeLive,
  type ActivityState,
} from '@/firewall/live-activity';
import { passesFilters, type FirewallFilters } from '@/firewall/page-filters';
import { formatBytes } from '@/lib/format-bytes';
import { shortCount } from '@/lib/format-count';
import { relativeTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';
import { useLiveTopic } from '@/live/use-live-topic';

import { useAddressParam } from './address-dialog';
import { CountryCode, FirewallCard, TONE_CLASS, type TrafficTone } from './firewall-ui';

/** The columns of a row: the way, the address, the service, the last five minutes, data, last, the arrow. */
const COLUMNS = 'grid-cols-[40px_minmax(200px,2.2fr)_minmax(140px,1.1fr)_88px_76px_84px_32px]';

/** The rows shown before "N more addresses". */
const FIRST_ROWS = 8;

/** What a column sorts by; `arrival` is the list's own order, new on top. */
type SortColumn = 'arrival' | 'address' | 'service' | 'recent' | 'data' | 'last';

/**
 * Sorts the rows by a column.
 *
 * @param rows - The rows, in arrival order.
 * @param sort - The column.
 * @param direction - Which way.
 * @returns The rows sorted; the arrival order breaks ties.
 */
function sortRows(
  rows: readonly FirewallLiveRow[],
  sort: SortColumn,
  direction: 'asc' | 'desc',
): FirewallLiveRow[] {
  if (sort === 'arrival') return [...rows];
  const sign = direction === 'asc' ? 1 : -1;
  /**
   * What a row is sorted by.
   *
   * @param row - The row.
   * @returns A number or a text.
   */
  const keyOf = (row: FirewallLiveRow): number | string =>
    sort === 'address'
      ? row.remote
      : sort === 'service'
        ? serviceName(row.service)
        : sort === 'recent'
          ? row.connections
          : sort === 'data'
            ? row.bytes
            : row.lastAt.getTime();
  return rows
    .map((row, index) => ({ row, index, key: keyOf(row) }))
    .sort((left, right) => {
      const order =
        typeof left.key === 'number' && typeof right.key === 'number'
          ? left.key - right.key
          : String(left.key).localeCompare(String(right.key), undefined, { numeric: true });
      return order === 0 ? left.index - right.index : order * sign;
    })
    .map((each) => each.row);
}

/**
 * Which way a row points, and in which colour.
 *
 * @param row - The row.
 * @returns The icon and the tone.
 */
function wayOf(row: FirewallLiveRow): {
  icon: 'arrow-down-left' | 'arrow-up-right' | 'shield-x';
  tone: TrafficTone;
} {
  if (row.outcome === 'stopped') return { icon: 'shield-x', tone: 'stop' };
  return row.direction === 'in'
    ? { icon: 'arrow-down-left', tone: 'in' }
    : { icon: 'arrow-up-right', tone: 'out' };
}

/**
 * Renders the card.
 *
 * @param props - The filters, and seeds for the gallery.
 * @param props.filters - The page's filters.
 * @param props.whoAddresses - The addresses the Who filter stands for, from the summary; null until known.
 * @param props.initial - A list to start from, instead of the live one.
 * @param props.now - The clock, for the gallery.
 * @returns The card.
 */
export function ActivityCard(props: {
  readonly filters: FirewallFilters;
  readonly whoAddresses: readonly string[] | null;
  readonly initial?: ActivityState | undefined;
  readonly now?: (() => number) | undefined;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<ActivityState>(props.initial ?? EMPTY_ACTIVITY);
  // Not told by an empty list: a quiet house's is empty too, and the server sends it all the same.
  const [isHere, setHere] = useState(props.initial !== undefined);
  const [sort, setSort] = useState<SortColumn>('arrival');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [isAllShown, setAllShown] = useState(false);
  const { filters, whoAddresses } = props;
  const who = useMemo(() => (whoAddresses === null ? null : new Set(whoAddresses)), [whoAddresses]);
  const clock = props.now ?? Date.now;
  const [now, setNow] = useState(clock());

  useLiveTopic('firewall', (message) => {
    if (message.type === 'firewall_live') {
      setState((current) => takeLive(current, message.live));
      setHere(true);
    }
  });

  // The bars slide and the "last" times age between messages.
  useEffect(() => {
    const timer = globalThis.setInterval(() => {
      setNow(clock());
    }, 5000);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [clock]);

  const all = useMemo(
    () =>
      state.order
        .map((remote) => state.rows.get(remote))
        .filter((row): row is FirewallLiveRow => row !== undefined),
    [state],
  );
  const matching = sortRows(
    all.filter((row) => passesFilters(row, filters, who)),
    sort,
    direction,
  );
  const shown = isAllShown ? matching : matching.slice(0, FIRST_ROWS);
  const more = matching.length - shown.length;

  // A column sorts down, then up, then back to the order of arrival.
  const paging: SortState<SortColumn> = {
    sort,
    direction,
    /**
     * Sorts by a column: down, then up, then back to the order of arrival.
     *
     * @param column - The column clicked.
     */
    toggleSort: (column) => {
      if (column !== sort) {
        setSort(column);
        setDirection(column === 'address' || column === 'service' ? 'asc' : 'desc');
      } else if (direction === (column === 'address' || column === 'service' ? 'asc' : 'desc')) {
        setDirection(direction === 'asc' ? 'desc' : 'asc');
      } else {
        setSort('arrival');
        setDirection('desc');
      }
    },
  };

  return (
    <FirewallCard
      title={
        <span className="inline-flex items-center gap-2.5">
          {t('firewall.activity.title', 'Activity')}
          {state.isPaused ? (
            <span className="inline-flex h-7 items-center gap-2 rounded-pill bg-warning-soft px-3 text-caption font-medium text-warning">
              <AppIcon id="pause" className="size-3.25" />
              {t('firewall.activity.pausedCount', 'Paused · {{n}} new', {
                n: state.newWhilePaused,
              })}
            </span>
          ) : (
            <span className="inline-flex h-7 items-center gap-2 rounded-pill bg-success-soft px-3 text-caption font-medium text-success">
              <span className="size-1.75 rounded-full bg-success shadow-[0_0_0_3px_var(--color-success-soft)]" />
              {t('firewall.activity.live', 'Live')}
            </span>
          )}
        </span>
      }
      sub={t(
        'firewall.activity.subLive',
        'The last 5 minutes, whatever the period; the filters still apply. One row per address: click it to open.',
      )}
      right={
        <Button
          variant="ghost"
          disabled={!isHere}
          onClick={() => {
            setState(setPaused(state, !state.isPaused));
          }}
        >
          <AppIcon id={state.isPaused ? 'play' : 'pause'} className="size-4" />
          {state.isPaused
            ? t('firewall.activity.resume', 'Resume')
            : t('firewall.activity.pause', 'Pause')}
        </Button>
      }
    >
      {state.isPaused && state.newWhilePaused > 0 ? (
        <button
          type="button"
          onClick={() => {
            setState(setPaused(state, false));
          }}
          className="mx-5 mb-1 rounded-field bg-primary/8 px-3.5 py-2 text-left text-ui-sm text-primary"
        >
          {t('firewall.activity.waiting', '{{n}} new addresses while paused · show them', {
            n: state.newWhilePaused,
          })}
        </button>
      ) : null}
      {!isHere ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-190">
            <div className={cn('grid items-center gap-3.5 pt-3 pr-3 pb-2 pl-5', COLUMNS)}>
              <span />
              <SortHeader
                column="address"
                label={t('firewall.activity.address', 'Address')}
                paging={paging}
              />
              <SortHeader
                column="service"
                label={t('firewall.activity.service', 'Service')}
                paging={paging}
              />
              <SortHeader
                column="recent"
                label={t('firewall.activity.fiveMinutes', '5 min')}
                paging={paging}
              />
              <SortHeader
                column="data"
                label={t('firewall.activity.data', 'Data')}
                paging={paging}
                className="text-right"
              />
              <SortHeader
                column="last"
                label={t('firewall.activity.last', 'Last')}
                paging={paging}
                className="text-right"
              />
              <span />
            </div>
            <div className="border-t border-border">
              {shown.length === 0 ? (
                <p className="px-5 py-8 text-center text-ui-sm text-foreground-subtle">
                  {all.length === 0
                    ? t('firewall.activity.empty', 'Nothing in the last 5 minutes.')
                    : t('firewall.activity.noMatch', 'No address matches.')}
                </p>
              ) : (
                shown.map((row, index) => (
                  <ActivityRow key={row.remote} row={row} now={now} isFirst={index === 0} />
                ))
              )}
              {more > 0 || isAllShown ? (
                <button
                  type="button"
                  aria-expanded={isAllShown}
                  onClick={() => {
                    setAllShown(!isAllShown);
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 border-t border-border text-ui-sm text-foreground-muted transition-colors hover:text-foreground"
                >
                  {isAllShown
                    ? t('firewall.activity.fewer', 'Fewer')
                    : t('firewall.activity.more', {
                        count: more,
                        defaultValue_one: '{{count}} more address in the last 5 minutes',
                        defaultValue_other: '{{count}} more addresses in the last 5 minutes',
                      })}
                  <AppIcon id={isAllShown ? 'chevron-up' : 'chevron-down'} size={15} />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </FirewallCard>
  );
}

/**
 * One address.
 *
 * @param props - The row.
 * @param props.row - What it shows.
 * @param props.now - The clock, for its bars and its last time.
 * @param props.isFirst - The first row has no line above.
 * @returns The row.
 */
function ActivityRow(props: {
  readonly row: FirewallLiveRow;
  readonly now: number;
  readonly isFirst: boolean;
}) {
  const { t } = useTranslation();
  const { row, now } = props;
  const way = wayOf(row);
  const look = TONE_CLASS[way.tone];
  const bars = barsAt(row, now);
  const max = Math.max(1, ...bars);
  const age = now - row.lastAt.getTime();
  const short = shortAddress(row.remote);
  const isLan = row.outcome === 'lan';
  const { open } = useAddressParam();

  return (
    <div
      className={cn(
        'relative grid items-center gap-3.5 py-2.5 pr-3 pl-5 transition-colors hover:bg-surface-raised',
        COLUMNS,
        !props.isFirst && 'border-t border-border',
      )}
    >
      <span
        title={
          row.outcome === 'stopped'
            ? t('firewall.activity.wayStopped', 'Stopped')
            : row.direction === 'in'
              ? t('firewall.activity.wayIn', 'Coming in')
              : t('firewall.activity.wayOut', 'Going out')
        }
        className={cn(
          'inline-flex size-9 items-center justify-center rounded-field',
          look.soft,
          look.text,
        )}
      >
        <AppIcon id={way.icon} className="size-4.25" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          {/* The whole row opens the address: this button's box covers it. */}
          <button
            type="button"
            title={short === row.remote ? undefined : row.remote}
            aria-label={t('firewall.activity.open', 'Open {{address}}', { address: row.remote })}
            onClick={() => {
              open(row.remote);
            }}
            className="font-mono text-ui whitespace-nowrap text-foreground after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary/50 focus-visible:after:ring-inset"
          >
            {short}
          </button>
          {row.person === null ? null : (
            <span className="inline-flex h-5 items-center rounded-pill bg-surface-raised px-2 text-micro whitespace-nowrap text-foreground-muted">
              {row.person}
            </span>
          )}
          {row.outcome === 'stopped' ? (
            <span
              className={cn(
                'inline-flex h-5 items-center rounded-pill px-2 text-micro font-medium',
                TONE_CLASS.stop.text,
                TONE_CLASS.stop.soft,
              )}
            >
              {t('firewall.activity.stoppedChip', 'Stopped')}
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-caption whitespace-nowrap text-foreground-subtle">
          {isLan ? (
            <>
              {row.device === null ? null : (
                <>
                  <span className="truncate">{row.device}</span>
                  <span className="text-foreground-disabled">·</span>
                </>
              )}
              <span className={TONE_CLASS.lan.text}>
                {t('firewall.activity.yourNetwork', 'Your network')}
              </span>
            </>
          ) : (
            <>
              {row.country === null ? null : <CountryCode code={row.country} isSmall />}
              <span className="truncate">
                {row.org ??
                  (row.country === null
                    ? t('firewall.activity.unknownPlace', 'Unknown place')
                    : regionName(row.country))}
              </span>
            </>
          )}
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-0.75">
        <span className="truncate text-ui-sm text-foreground-muted">
          {serviceName(row.service)}
          {isContainer(row.service) ? ` · ${t('firewall.activity.container', 'container')}` : ''}
        </span>
        <span className="font-mono text-micro text-foreground-subtle">
          {row.direction === 'out'
            ? t('firewall.activity.toPort', 'to {{port}}', { port: row.port })
            : t('firewall.activity.onPort', 'on {{port}}', { port: row.port })}
        </span>
      </span>
      <span
        title={t('firewall.activity.connections', '{{n}} connections', {
          n: row.connections >= 1000 ? shortCount(row.connections) : row.connections,
        })}
        className="inline-flex h-4.5 items-end gap-0.5"
      >
        {bars.map((value, index) => (
          <span
            // The bars have no identity of their own: their place is the moment they stand for.
            // eslint-disable-next-line react/no-array-index-key
            key={index}
            className={cn(
              'w-0.75 rounded-[1px]',
              value > 0 ? cn(look.bg, 'opacity-85') : 'bg-border-strong',
            )}
            /* eslint-disable-next-line react/forbid-dom-props -- a bar's height is its count. */
            style={{ height: Math.max(2, Math.round((value / max) * 18)) }}
          />
        ))}
      </span>
      <span className="text-right font-mono text-caption text-foreground-muted">
        {formatBytes(row.bytes)}
      </span>
      <span
        className={cn(
          'text-right text-caption whitespace-nowrap',
          age < 30_000 ? 'text-success' : 'text-foreground-subtle',
        )}
      >
        {age < 30_000 ? t('firewall.activity.now', 'now') : relativeTime(row.lastAt, new Date(now))}
      </span>
      <span
        aria-hidden="true"
        className="inline-flex size-7 items-center justify-center text-foreground-subtle"
      >
        <AppIcon id="chevron-right" className="size-4" />
      </span>
    </div>
  );
}
