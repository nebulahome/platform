/**
 * Every line of the log, newest first, day by day.
 */
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import type { LogLineView } from '@nebulahome/contracts';
import { Button, Card, NoMatches, Note } from '@nebulahome/ui';

import { LogRow } from '@/components/log-row';
import { toMessage } from '@/lib/error-message';
import type { ReadLine } from '@/lib/log-lines';
import { byDay } from '@/library/device-activity';
import { fetchLogLines, LOG_QUERY_KEYS, type LogSelection } from '@/logs/api';
import { useSourceNames } from '@/logs/log-text';
import { SettingsSection } from '@/routes/settings/settings-ui';

/** What the list needs. */
export type LogsLinesProps = {
  readonly selection: LogSelection;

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
    ...(line.device === null ? {} : { instanceId: line.device.slug }),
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
 * Renders the lines.
 *
 * @param props - See {@link LogsLinesProps}.
 * @returns The list.
 */
export function LogsLines(props: LogsLinesProps) {
  const { t } = useTranslation();
  const { selection, onClear } = props;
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
  });

  if (list.isPending) {
    return <p className="text-ui text-foreground-subtle">{t('common.loading', 'Loading…')}</p>;
  }

  if (list.isError) {
    return <Note tone="danger">{toMessage(list.error)}</Note>;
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
