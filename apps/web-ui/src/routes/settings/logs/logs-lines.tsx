/**
 * Every line of the log, newest first, day by day.
 */
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { LogLineView } from '@nebulahome/contracts';
import { Button, Card, Loading, NoMatches, Note } from '@nebulahome/ui';

import { LogRow } from '@/components/log-row';
import { toMessage } from '@/lib/error-message';
import { isWaiting } from '@/lib/is-waiting';
import type { ReadLine } from '@/lib/log-lines';
import { byDay } from '@/library/device-activity';
import { fetchLogLines, LOG_QUERY_KEYS, type LogSelection } from '@/logs/api';
import { useSourceNames } from '@/logs/log-text';
import { SettingsSection } from '@/routes/settings/settings-ui';

/** How often the newest lines are read again, and how soon lines on their way are looked for. */
const REFRESH_MS = 15_000;
const SOON_MS = 2_000;

/** What the list needs. */
export type LogsLinesProps = {
  readonly selection: LogSelection;

  /** Whether the graph above is still being read: the two are one view, and wait once. */
  readonly isGraphWaiting: boolean;

  /** Shows everything again; absent when nothing is left out. */
  readonly onClear?: (() => void) | undefined;
};

/**
 * A line as a log's row reads it.
 *
 * @param line - The line.
 * @returns Its level, its message, and what it carried.
 */
function readOf(line: LogLineView): ReadLine {
  const json = {
    ...(line.device === null ? {} : { instanceId: line.device.id }),
    ...line.context,
    ...(line.traceId === null ? {} : { traceId: line.traceId }),
  };

  return {
    level: line.level,
    message: line.message,
    segments: [{ text: line.message, tone: null, isBold: false }],
    json: Object.keys(json).length === 0 ? null : json,
  };
}

/**
 * How soon to look again. The newest lines alone, while no older ones are loaded; and quickly when
 * a link came for lines that are not here yet: they take a moment to get from the service.
 *
 * @param pages - The pages loaded.
 * @param isOfOneAction - Whether the lines are those of one piece of work.
 * @returns The wait in milliseconds; false for not at all.
 */
function refreshAfter(
  pages: readonly { readonly items: readonly unknown[] }[] | undefined,
  isOfOneAction: boolean,
): number | false {
  if (pages === undefined || pages.length > 1) {
    return false;
  }

  return isOfOneAction && pages[0]?.items.length === 0 ? SOON_MS : REFRESH_MS;
}

/**
 * Whether no older lines are loaded.
 *
 * @param query - The list's query.
 * @param query.state - What it holds.
 * @param query.state.data - The pages loaded.
 * @returns True when the newest are all there is.
 */
function hasOnlyNewest(query: {
  readonly state: { readonly data: { readonly pages: readonly unknown[] } | undefined };
}): boolean {
  return (query.state.data?.pages.length ?? 0) < 2;
}

/**
 * Renders the lines.
 *
 * @param props - See {@link LogsLinesProps}.
 * @returns The list.
 */
export function LogsLines(props: LogsLinesProps) {
  const { t } = useTranslation();
  const { selection, isGraphWaiting, onClear } = props;
  const nameOf = useSourceNames();
  const list = useInfiniteQuery({
    queryKey: [...LOG_QUERY_KEYS.lines, selection],
    initialPageParam: undefined as string | undefined,

    /**
     * Reads one page of lines.
     *
     * @param context - What TanStack Query provides.
     * @param context.pageParam - Where the page starts.
     * @param context.signal - Cancels the request.
     * @returns The page.
     */
    queryFn: async ({ pageParam, signal }) => fetchLogLines(selection, pageParam, signal),

    /**
     * Where the next page starts.
     *
     * @param page - The last page read.
     * @returns Its cursor; undefined at the end.
     */
    getNextPageParam: (page) => page.nextCursor,
    placeholderData: keepPreviousData,
    // Older pages were read one by one: coming back to the tab does not read them all again.
    refetchOnMount: hasOnlyNewest,
    refetchOnWindowFocus: hasOnlyNewest,
    refetchOnReconnect: hasOnlyNewest,

    /**
     * How soon to look for new lines.
     *
     * @param query - The query.
     * @returns The wait, or false.
     */
    refetchInterval: (query) => refreshAfter(query.state.data?.pages, selection.trace !== ''),
  });

  if (isGraphWaiting || isWaiting(list)) {
    return <Loading size="page" />;
  }

  // A page that failed takes none of the lines already here with it.
  const failure = list.isError ? <Note tone="danger">{toMessage(list.error)}</Note> : null;

  if (list.data === undefined) {
    return failure;
  }

  const days = byDay(list.data.pages.flatMap((page) => page.items));

  if (days.length === 0) {
    return (
      <Card>
        <NoMatches
          query={selection.q}
          isInPanel
          message={t('logs.noLines', 'No line with these filters.')}
          {...(onClear === undefined
            ? {}
            : { onClear, clearLabel: t('common.showEverything', 'Show everything') })}
        />
      </Card>
    );
  }

  return (
    <>
      {failure}
      {days.map(({ day, lines }) => (
        <SettingsSection key={day} label={day} isBare>
          <Card className="overflow-hidden py-1.5 font-mono text-caption leading-relaxed">
            <ul>
              {lines.map((line) => (
                <LogRow
                  key={line.id}
                  line={{ at: line.time, stream: 'stdout' }}
                  read={readOf(line)}
                  source={nameOf(line.source)}
                  search={selection.q}
                  isWrapped
                />
              ))}
            </ul>
          </Card>
        </SettingsSection>
      ))}
      {list.hasNextPage ? (
        <Button
          variant="bare"
          size="compact"
          className="-mt-4 self-start"
          isBusy={list.isFetchingNextPage}
          onClick={() => {
            void list.fetchNextPage();
          }}
        >
          {t('logs.older', 'Load older lines')}
        </Button>
      ) : null}
    </>
  );
}
