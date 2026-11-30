/**
 * System › Firewall › an address's requests (HANDOFF_FIREWALL.md §10.3, board FW-Requests): what the firewall does
 * with it, four numbers, its last two hours, and every call it made to Nebula's API, newest first, with the
 * firewall's own events among them and the connections to ports that carry no request. Repeats in a row are one
 * line that opens on each time; the list is also a CSV.
 */
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';

import type {
  FirewallAddressDetail,
  FirewallRequestItem,
  FirewallRequests,
} from '@nebulahome/contracts';
import { AppIcon, Button, cn, PageHeader, Switch, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import {
  FIREWALL_QUERY_KEYS,
  downloadFirewallCsv,
  fetchFirewallAddress,
  fetchFirewallRequests,
  requestsCsvPath,
} from '@/firewall/api';
import { eventText, requestResultText, shortAddress } from '@/firewall/firewall-text';
import { toMessage } from '@/lib/error-message';
import { formatBytes } from '@/lib/format-bytes';
import { clockText } from '@/lib/format-time';
import { useDebounced } from '@/lib/use-debounced';
import { SearchField } from '@/routes/library/search-field';

import { addressFacts, copyAddress } from './address-dialog';
import { AddressBars, AddressStatusCard, statusClass } from './address-parts';
import { BlockDialog } from './block-dialog';
import { FirewallCard } from './firewall-ui';

/** The chips over the list. */
type Result = 'all' | 'answered' | 'refused' | 'stopped';

/** Rows a page of the list holds. */
const PAGE_SIZE = 100;

/** The list's columns. */
const COLUMNS = 'grid-cols-[110px_minmax(200px,2.4fr)_minmax(180px,1.4fr)_72px_72px_28px]';

/** A request, or a run of the same request in a row. */
type Line =
  | { readonly kind: 'single'; readonly item: FirewallRequestItem }
  | {
      readonly kind: 'group';
      readonly runs: readonly Extract<FirewallRequestItem, { kind: 'request' }>[];
    };

/**
 * Groups the same request in a row - method, path and result - into one line.
 *
 * @param items - The items, newest first.
 * @param isGrouped - Whether to group.
 * @returns The lines.
 */
export function linesOf(items: readonly FirewallRequestItem[], isGrouped: boolean): Line[] {
  const lines: Line[] = [];
  for (const item of items) {
    const last = lines.at(-1);
    if (isGrouped && item.kind === 'request' && last !== undefined) {
      const head = last.kind === 'group' ? last.runs[0] : last.item;
      if (
        head?.kind === 'request' &&
        head.method === item.method &&
        head.path === item.path &&
        head.status === item.status
      ) {
        const runs = last.kind === 'group' ? last.runs : [head];
        lines[lines.length - 1] = { kind: 'group', runs: [...runs, item] };
        continue;
      }
    }
    lines.push({ kind: 'single', item });
  }
  return lines;
}

/**
 * One of the four numbers.
 *
 * @param props - Its label, value and line.
 * @param props.label - What it counts.
 * @param props.value - The count.
 * @param props.sub - A line under it.
 * @param props.dot - The colour of its dot, if any.
 * @returns The tile.
 */
function Tile(props: {
  readonly label: string;
  readonly value: number;
  readonly sub: string;
  readonly dot?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-card border border-border bg-surface px-4 py-3.5 shadow-edge">
      <span className="flex items-center gap-1.5 text-ui-sm text-foreground-muted">
        {props.dot === undefined ? null : (
          <span aria-hidden="true" className={cn('size-1.5 rounded-full', props.dot)} />
        )}
        {props.label}
      </span>
      <span className="font-mono text-[26px] leading-none text-foreground">
        {props.value.toLocaleString()}
      </span>
      <span className="text-caption text-foreground-subtle">{props.sub}</span>
    </div>
  );
}

/**
 * Renders the page.
 *
 * @returns The page.
 */
export function RequestsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const can = useSession((state) => state.can);
  const ip = decodeURIComponent(useParams()['ip'] ?? '');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [result, setResult] = useState<Result>('all');
  const [isGrouped, setGrouped] = useState(true);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [isBlocking, setBlocking] = useState(false);

  const detail = useQuery<FirewallAddressDetail>({
    queryKey: [...FIREWALL_QUERY_KEYS.address, ip],
    /**
     * Reads it.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns What it read.
     */
    queryFn: async ({ signal }) => fetchFirewallAddress(ip, signal),
    refetchInterval: 15_000,
  });
  const list = useInfiniteQuery({
    queryKey: [...FIREWALL_QUERY_KEYS.requests, ip, q, result],
    /**
     * Reads it.
     *
     * @param context - What TanStack Query provides.
     * @param context.pageParam - Where the page starts.
     * @param context.signal - Cancels the request.
     * @returns What it read.
     */
    queryFn: async ({ pageParam, signal }): Promise<FirewallRequests> =>
      fetchFirewallRequests(ip, { q, result, cursor: pageParam, limit: PAGE_SIZE }, signal),
    initialPageParam: undefined as string | undefined,
    /**
     * Where the next page starts.
     *
     * @param page - The last page read.
     * @returns The cursor, or undefined at the end.
     */
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

  const items = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  const totals = list.data?.pages[0]?.totals ?? { all: 0, answered: 0, refused: 0, stopped: 0 };
  const lines = useMemo(() => linesOf(items, isGrouped), [items, isGrouped]);
  const info = detail.data;

  /** Downloads the address's requests. */
  const download = (): void => {
    downloadFirewallCsv(
      requestsCsvPath(ip),
      `firewall-requests-${ip.replaceAll(':', '-')}.csv`,
    ).catch((error: unknown) => {
      toast.error({
        title: t('firewall.requests.csvFailed', 'Could not download the list'),
        message: toMessage(error),
      });
    });
  };

  /**
   * Opens or closes a group.
   *
   * @param key - The group.
   */
  const toggle = (key: string): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const chips: [Result, string, number][] = [
    ['all', t('firewall.requests.all', 'All'), totals.all],
    ['answered', t('firewall.requests.answered', 'Answered'), totals.answered],
    ['refused', t('firewall.requests.refused', 'Refused'), totals.refused],
    ['stopped', t('firewall.requests.stoppedChip', 'Stopped'), totals.stopped],
  ];

  return (
    <div className="page-scroll flex min-h-0 min-w-0 grow flex-col gap-4 pt-6 pb-10 *:shrink-0">
      <PageHeader
        crumb={
          <button
            type="button"
            className="inline-flex items-center gap-1 text-ui-sm text-foreground-subtle hover:text-foreground"
            onClick={() => void navigate('/firewall')}
          >
            <AppIcon id="chevron-left" className="size-3.5" />
            {t('nav.firewall', 'Firewall')}
          </button>
        }
        title={
          <span className="font-mono" title={ip}>
            {shortAddress(ip)}
          </span>
        }
        meta={
          info === undefined
            ? undefined
            : [
                addressFacts(info),
                info.firstAt === null
                  ? null
                  : t('firewall.requests.firstSeen', 'first seen {{when}}', {
                      when: clockText(info.firstAt),
                    }),
              ]
                .filter((part) => part !== null && part !== '')
                .join(' · ')
        }
        actions={
          <Button
            variant="ghost"
            onClick={() => {
              copyAddress(ip, t);
            }}
          >
            <AppIcon id="copy" className="size-4" />
            {t('firewall.address.copy', 'Copy address')}
          </Button>
        }
      />

      {info === undefined ? null : (
        <AddressStatusCard
          detail={info}
          canWrite={can('firewall:write')}
          onBlock={() => {
            setBlocking(true);
          }}
        />
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <Tile
          label={t('firewall.requests.total', 'Requests and connections')}
          value={totals.all}
          sub={t('firewall.requests.kept', 'In the last 7 days')}
        />
        <Tile
          label={t('firewall.requests.answered', 'Answered')}
          value={totals.answered}
          sub={t('firewall.requests.answeredSub', 'Calls the server answered')}
          dot="bg-success"
        />
        <Tile
          label={t('firewall.requests.refused', 'Refused')}
          value={totals.refused}
          sub={t('firewall.requests.refusedSub', 'Wrong password, sign-in needed, too many')}
          dot="bg-warning"
        />
        <Tile
          label={t('firewall.requests.stoppedChip', 'Stopped')}
          value={totals.stopped}
          sub={t('firewall.requests.stoppedSub', 'Connections the firewall dropped')}
          dot="bg-tag-orange"
        />
      </div>

      {info === undefined ? null : (
        <FirewallCard
          title={t('firewall.address.bars', 'Every 5 minutes, the last 2 hours')}
          sub={t('firewall.requests.barsSub', 'Let in, and stopped by the firewall.')}
        >
          <div className="px-5 pt-3 pb-4">
            <AddressBars bars={info.bars} />
          </div>
        </FirewallCard>
      )}

      <FirewallCard
        title={t('firewall.requests.title', 'Requests')}
        sub={t(
          'firewall.requests.sub',
          'Newest first, calls to Nebula’s API only. Repeats in a row are grouped: open a group for each time. Other ports show the connection.',
        )}
        right={
          <Button variant="ghost" onClick={download}>
            <AppIcon id="download" className="size-4" />
            {t('firewall.addresses.csv', 'Download CSV')}
          </Button>
        }
      >
        <div className="flex flex-col gap-3 px-5 pt-3.5 pb-3">
          <SearchField
            className="w-full lg:w-full"
            placeholder={t('firewall.requests.search', 'Search a path, a status or a username')}
            value={search}
            onChange={setSearch}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1">
              {chips.map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={result === value}
                  onClick={() => {
                    setResult(value);
                  }}
                  className={cn(
                    'inline-flex h-8 items-center gap-2 rounded-pill border px-3 text-ui-sm',
                    result === value
                      ? 'border-border-strong bg-surface-raised font-medium text-foreground'
                      : 'border-transparent text-foreground-muted hover:text-foreground',
                  )}
                >
                  {label}
                  <span className="font-mono text-caption text-foreground-subtle">{count}</span>
                </button>
              ))}
            </div>
            <span className="flex items-center gap-2.5 text-ui-sm text-foreground-muted">
              {t('firewall.requests.group', 'Group repeats')}
              <Switch
                label={t('firewall.requests.group', 'Group repeats')}
                isOn={isGrouped}
                onChange={setGrouped}
              />
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[820px]">
            <div
              className={cn(
                'grid items-center gap-3 border-t border-border px-5 py-2.5 font-mono text-label text-foreground-subtle uppercase',
                COLUMNS,
              )}
            >
              <span>{t('firewall.requests.time', 'Time')}</span>
              <span>{t('firewall.requests.request', 'Request')}</span>
              <span>{t('firewall.requests.result', 'Result')}</span>
              <span className="text-right">{t('firewall.requests.size', 'Size')}</span>
              <span className="text-right">{t('firewall.requests.took', 'Took')}</span>
              <span />
            </div>
            {lines.length === 0 ? (
              <p className="m-0 border-t border-border px-5 py-8 text-center text-ui-sm text-foreground-subtle">
                {list.isPending
                  ? t('firewall.requests.loading', 'Reading the requests…')
                  : t('firewall.requests.empty', 'No request matches.')}
              </p>
            ) : null}
            {lines.map((line) => {
              const key =
                line.kind === 'group'
                  ? `g-${String(line.runs[0]?.time.getTime() ?? 0)}`
                  : `${line.item.kind}-${String(line.item.time.getTime())}`;
              return (
                <Fragment key={key}>
                  <LineRow
                    line={line}
                    isOpen={open.has(key)}
                    onToggle={() => {
                      toggle(key);
                    }}
                  />
                  {line.kind === 'group' && open.has(key) ? <GroupRuns runs={line.runs} /> : null}
                </Fragment>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-caption text-foreground-subtle">
              <span>
                {t(
                  'firewall.requests.footer',
                  '{{shown}} of {{total}} · requests are kept 7 days, totals 1 year',
                  { shown: items.length, total: totals.all },
                )}
              </span>
              {list.hasNextPage ? (
                <Button
                  variant="bare"
                  size="compact"
                  isBusy={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                >
                  {t('firewall.requests.more', 'Show more')}
                </Button>
              ) : (
                <span>
                  {t(
                    'firewall.requests.secrets',
                    'Secrets in a path, such as a webhook id or a calendar link, are hidden: /api/hooks/•••••',
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
      </FirewallCard>

      {isBlocking && info !== undefined ? (
        <BlockDialog
          detail={info}
          onClose={() => {
            setBlocking(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * One line of the list.
 *
 * @param props - The line, and whether its group is open.
 * @param props.line - The line.
 * @param props.isOpen - Whether its group is open.
 * @param props.onToggle - Opens or closes its group.
 * @returns The row.
 */
function LineRow(props: {
  readonly line: Line;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { line } = props;
  const item = line.kind === 'group' ? line.runs[0] : line.item;
  if (item === undefined) return null;

  if (item.kind === 'event') {
    const text = eventText(item.event, item.details);
    return (
      <div className="flex items-center gap-3 border-t border-border bg-warning/5 px-5 py-2.5">
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-tile bg-warning-soft text-warning">
          <AppIcon id="bot" className="size-3.5" />
        </span>
        <span className="text-ui-sm font-medium text-warning">{text.title}</span>
        <span className="min-w-0 flex-1 truncate text-ui-sm text-foreground-muted">
          {text.text}
        </span>
        <span className="font-mono text-caption text-foreground-subtle">
          {clockText(item.time)}
        </span>
      </div>
    );
  }

  const first = line.kind === 'group' ? line.runs.at(-1) : item;
  const repeats =
    item.kind === 'connection'
      ? item.connections
      : line.kind === 'group'
        ? line.runs.reduce((sum, run) => sum + run.repeats, 0)
        : item.repeats;
  const bytes =
    item.kind === 'request'
      ? line.kind === 'group'
        ? line.runs.reduce((sum, run) => sum + run.bytes, 0)
        : item.bytes
      : null;
  const isStopped = item.kind === 'connection' && item.outcome === 'stopped';
  const start = first?.time ?? item.time;
  const end = item.lastAt;

  return (
    <div className={cn('grid items-center gap-3 border-t border-border px-5 py-2.5', COLUMNS)}>
      <span className="flex flex-col">
        <span className="font-mono text-ui-sm text-foreground">{clockText(end)}</span>
        {start.getTime() === end.getTime() ? null : (
          <span className="font-mono text-caption text-foreground-subtle">
            {t('firewall.requests.from', 'from {{time}}', { time: clockText(start) })}
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        {item.kind === 'request' ? (
          <>
            <span className="rounded-[5px] bg-surface-raised px-1.5 font-mono text-caption text-foreground-muted">
              {item.method}
            </span>
            <span
              className="min-w-0 truncate font-mono text-ui-sm text-foreground"
              title={item.path}
            >
              {item.path}
            </span>
          </>
        ) : (
          <>
            <span className="font-mono text-ui-sm text-foreground">
              {t('firewall.requests.connection', 'Connection')}
            </span>
            <span className="truncate text-caption text-foreground-subtle">
              {t('firewall.requests.noRequest', 'no request reached the server')}
              {item.port === null ? '' : ` · ${String(item.port)}`}
            </span>
          </>
        )}
        {repeats > 1 ? (
          <span className="rounded-pill bg-primary/12 px-1.5 font-mono text-caption text-foreground">
            ×{repeats.toLocaleString()}
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 items-center gap-2 text-ui-sm text-foreground-muted">
        {item.kind === 'request' ? (
          <>
            <span
              className={cn(
                'rounded-[5px] px-1.5 font-mono text-caption',
                statusClass(item.status),
              )}
            >
              {item.status}
            </span>
            <span className="truncate">{requestResultText(item.status, item.path)}</span>
          </>
        ) : (
          <span
            className={cn(
              'flex items-center gap-1.5',
              isStopped ? 'text-tag-orange' : 'text-foreground-muted',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('size-1.5 rounded-full', isStopped ? 'bg-tag-orange' : 'bg-primary')}
            />
            {isStopped
              ? t('firewall.requests.stopped', 'Stopped by the firewall')
              : t('firewall.requests.letIn', 'Let in')}
          </span>
        )}
      </span>
      <span className="text-right font-mono text-caption text-foreground-muted">
        {bytes === null ? '–' : formatBytes(bytes)}
      </span>
      <span className="text-right font-mono text-caption text-foreground-muted">
        {item.kind === 'request'
          ? t('firewall.requests.ms', '{{n}} ms', { n: item.durationMs })
          : '–'}
      </span>
      {line.kind === 'group' ? (
        <button
          type="button"
          aria-expanded={props.isOpen}
          aria-label={t('firewall.requests.eachTime', 'Each time')}
          onClick={props.onToggle}
          className="inline-flex size-7 items-center justify-center rounded-full text-foreground-subtle hover:bg-surface-raised hover:text-foreground"
        >
          <AppIcon id={props.isOpen ? 'chevron-down' : 'chevron-right'} className="size-4" />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

/**
 * The runs of an open group: each time, with the username tried.
 *
 * @param props - The runs.
 * @param props.runs - Newest first.
 * @returns The rows.
 */
function GroupRuns(props: {
  readonly runs: readonly Extract<FirewallRequestItem, { kind: 'request' }>[];
}) {
  const { t } = useTranslation();
  const agent = props.runs.find((run) => run.userAgent !== null)?.userAgent ?? null;
  return (
    <div className="border-t border-border bg-foreground/2 pb-2">
      {props.runs.map((run) => (
        <div
          key={run.time.getTime()}
          className={cn('grid items-center gap-3 px-5 py-1.5', COLUMNS)}
        >
          <span className="border-l border-border-strong pl-3 font-mono text-caption text-foreground-muted">
            {clockText(run.lastAt)}
          </span>
          <span className="text-caption text-foreground-subtle">
            {run.username === null ? null : (
              <>
                {t('firewall.requests.as', 'as')}{' '}
                <span className="font-mono text-foreground">{run.username}</span>
              </>
            )}
            {run.repeats > 1 ? ` ×${String(run.repeats)}` : ''}
          </span>
          <span>
            <span
              className={cn('rounded-[5px] px-1.5 font-mono text-caption', statusClass(run.status))}
            >
              {run.status}
            </span>
          </span>
          <span className="text-right font-mono text-caption text-foreground-muted">
            {formatBytes(run.bytes)}
          </span>
          <span className="text-right font-mono text-caption text-foreground-muted">
            {t('firewall.requests.ms', '{{n}} ms', { n: run.durationMs })}
          </span>
          <span />
        </div>
      ))}
      <p className="m-0 px-8 pt-1 text-caption text-foreground-subtle">
        {agent === null
          ? t('firewall.requests.usernames', 'Usernames are kept, passwords never.')
          : t(
              'firewall.requests.usernamesAgent',
              'Usernames are kept, passwords never. Client: {{agent}}.',
              {
                agent,
              },
            )}
      </p>
    </div>
  );
}
