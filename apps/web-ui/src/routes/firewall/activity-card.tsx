/**
 * Activity (board FW-Page, FW-States): the last five minutes, one row per address, live. A row stays where it is
 * and counts up; a new address comes in at the top. Pause holds the list still and counts what waits.
 *
 * The topic is followed only while the page is open (HANDOFF_FIREWALL.md §9.4): on subscribing, the server sends
 * the whole list, then the changes at most once a second.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FirewallLiveRow } from '@nebulahome/contracts';
import { AppIcon, Button, cn, TextField } from '@nebulahome/ui';

import { isContainer, serviceName, shortAddress } from '@/firewall/firewall-text';
import {
  barsAt,
  EMPTY_ACTIVITY,
  passesFilter,
  setPaused,
  takeLive,
  type ActivityFilter,
  type ActivityState,
} from '@/firewall/live-activity';
import { formatBytes } from '@/lib/format-bytes';
import { shortCount } from '@/lib/format-count';
import { relativeTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';
import { useDebounced } from '@/lib/use-debounced';
import { useLiveTopic } from '@/live/use-live-topic';

import { useAddressParam } from './address-dialog';
import { CountryCode, FirewallCard, TONE_CLASS, type TrafficTone } from './firewall-ui';

/** The columns of a row. */
const COLUMNS = 'grid-cols-[40px_minmax(200px,2.2fr)_minmax(140px,1.1fr)_64px_64px_76px_76px_32px]';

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
 * Whether a row matches what was searched.
 *
 * @param row - The row.
 * @param query - The search, lower case.
 * @returns True when one of its words does.
 */
function matches(row: FirewallLiveRow, query: string): boolean {
  if (query === '') return true;
  return [
    row.remote,
    row.device,
    row.person,
    row.org,
    row.country,
    row.country === null ? null : regionName(row.country),
    serviceName(row.service),
    String(row.port),
  ]
    .filter((text): text is string => text !== null)
    .some((text) => text.toLowerCase().includes(query));
}

/**
 * Renders the card.
 *
 * @param props - Seeds for the gallery.
 * @param props.initial - A list to start from, instead of the live one.
 * @param props.now - The clock, for the gallery.
 * @returns The card.
 */
export function ActivityCard(props: {
  readonly initial?: ActivityState | undefined;
  readonly now?: (() => number) | undefined;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<ActivityState>(props.initial ?? EMPTY_ACTIVITY);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim().toLowerCase(), 200);
  const clock = props.now ?? Date.now;
  const [now, setNow] = useState(clock());

  useLiveTopic('firewall', (message) => {
    if (message.type === 'firewall_live') setState((current) => takeLive(current, message.live));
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
  const counts: Record<ActivityFilter, number> = {
    all: all.length,
    lan: all.filter((row) => passesFilter(row, 'lan')).length,
    internet: all.filter((row) => passesFilter(row, 'internet')).length,
    stopped: all.filter((row) => passesFilter(row, 'stopped')).length,
  };
  const shown = all.filter((row) => passesFilter(row, filter) && matches(row, query));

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
        'firewall.activity.sub',
        'The last 5 minutes, one row per address. A row stays where it is and counts up; a new address comes in at the top.',
      )}
      right={
        <Button
          variant="ghost"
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
      <div className="flex flex-col gap-2.5 px-5 pt-3.5 pb-1.5">
        <TextField
          label={t('firewall.activity.search', 'Search')}
          isLabelHidden
          type="search"
          value={search}
          placeholder={t(
            'firewall.activity.searchPlaceholder',
            'Search an address, a device, a country or a service',
          )}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
        <div
          role="group"
          aria-label={t('firewall.activity.show', 'Show')}
          className="flex flex-wrap gap-1"
        >
          {(['all', 'lan', 'internet', 'stopped'] as const).map((each) => (
            <button
              key={each}
              type="button"
              aria-pressed={filter === each}
              onClick={() => {
                setFilter(each);
              }}
              className={cn(
                'inline-flex h-9 items-center gap-2 rounded-pill border px-3.5 text-ui-sm whitespace-nowrap',
                filter === each
                  ? 'border-border-strong bg-surface-raised font-medium text-foreground'
                  : 'border-transparent text-foreground-muted hover:text-foreground',
              )}
            >
              {each === 'all'
                ? t('firewall.activity.all', 'All')
                : each === 'lan'
                  ? t('firewall.activity.lan', 'Your network')
                  : each === 'internet'
                    ? t('firewall.activity.internet', 'Internet')
                    : t('firewall.activity.stopped', 'Stopped')}
              <span
                className={cn(
                  'font-mono text-caption',
                  filter === each ? 'text-foreground-muted' : 'text-foreground-subtle',
                )}
              >
                {counts[each]}
              </span>
            </button>
          ))}
        </div>
      </div>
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
      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          <div className={cn('grid items-center gap-3.5 pt-3 pr-3 pb-2 pl-5', COLUMNS)}>
            <span />
            <Caps>{t('firewall.activity.address', 'Address')}</Caps>
            <Caps>{t('firewall.activity.service', 'Service')}</Caps>
            <Caps isRight>{t('firewall.activity.count', 'Count')}</Caps>
            <Caps>{t('firewall.activity.fiveMinutes', '5 min')}</Caps>
            <Caps isRight>{t('firewall.activity.data', 'Data')}</Caps>
            <Caps isRight>{t('firewall.activity.last', 'Last')}</Caps>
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
          </div>
        </div>
      </div>
    </FirewallCard>
  );
}

/**
 * A column's caption.
 *
 * @param props - The caption.
 * @param props.children - Its text.
 * @param props.isRight - Aligned right, over numbers.
 * @returns The caption.
 */
function Caps(props: { readonly children: string; readonly isRight?: boolean }) {
  return (
    <span
      className={cn(
        'font-mono text-label text-foreground-subtle uppercase',
        props.isRight === true && 'text-right',
      )}
    >
      {props.children}
    </span>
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
        'grid items-center gap-3.5 py-2.5 pr-3 pl-5',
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
          <span
            title={short === row.remote ? undefined : row.remote}
            className="font-mono text-ui whitespace-nowrap text-foreground"
          >
            {short}
          </span>
          {row.person === null ? null : (
            <span className="inline-flex h-5 items-center rounded-pill bg-surface-raised px-2 text-[11.5px] whitespace-nowrap text-foreground-muted">
              {row.person}
            </span>
          )}
          {row.outcome === 'stopped' ? (
            <span
              className={cn(
                'inline-flex h-5 items-center rounded-pill px-2 text-[11.5px] font-medium',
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
        <span className="font-mono text-[11.5px] text-foreground-subtle">
          {row.direction === 'out'
            ? t('firewall.activity.toPort', 'to {{port}}', { port: row.port })
            : t('firewall.activity.onPort', 'on {{port}}', { port: row.port })}
        </span>
      </span>
      <span className="text-right font-mono text-ui-sm text-foreground">
        ×{row.connections >= 1000 ? shortCount(row.connections) : row.connections}
      </span>
      <span aria-hidden="true" className="inline-flex h-4.5 items-end gap-0.5">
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
      <button
        type="button"
        aria-label={t('firewall.activity.open', 'Open {{address}}', { address: row.remote })}
        onClick={() => {
          open(row.remote);
        }}
        className="inline-flex size-7 items-center justify-center rounded-full text-foreground-subtle hover:bg-surface-raised hover:text-foreground"
      >
        <AppIcon id="chevron-right" className="size-4" />
      </button>
    </div>
  );
}
